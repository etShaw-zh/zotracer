import { isMcpAgent, MCP_CLIENTS, type McpAgent } from "./db/mcp";
import { detectedAgents } from "./mcpConnectors";
import type { ConnectorFiles } from "./mcpFiles";
import type { SkillBundle } from "./researchSetup";
import { maxSkills, primarySkill, newer } from "./researchUpdateFeed";
import type { ResearchUpdates } from "./researchUpdates";
import {
  changeSkill,
  inspectSkill,
  inspectSkillState,
  SkillConflict,
  skillDirectory,
  type SkillStatus,
} from "./skillInstallations";

type Options = {
  files: () => ConnectorFiles;
  builtin: () => Promise<SkillBundle>;
  updates: ResearchUpdates;
  stopped: () => boolean;
};
type Target = {
  id: string;
  client: McpAgent;
  version: string;
  installedVersion?: string;
};
type Action = "install" | "installLocal" | "update" | "remove" | "adopt";
type Reason =
  | "download"
  | "changed"
  | "missing"
  | "modified"
  | "unavailable"
  | "io"
  | "busy";
type Outcome = Target & {
  result: "done" | "skipped" | "failed";
  reason?: Reason;
};

function outcome(target: Target, reason?: Reason): Outcome {
  if (!reason) return { ...target, result: "done" };
  const skipped =
    reason === "changed" || reason === "missing" || reason === "modified";
  return { ...target, result: skipped ? "skipped" : "failed", reason };
}

// Client requests identify a catalog entry and a detected agent, never a
// filesystem path or downloaded content. Recheck both before writing.
export class SkillManager {
  private busy = false;
  private writing = false;
  constructor(private options: Options) {}

  get synchronizing() {
    return this.writing;
  }

  private catalog() {
    const { skill, skills } = this.options.updates.getState();
    return [
      { id: primarySkill, name: undefined, description: undefined, ...skill },
      ...skills,
    ].map(({ id, name, description, version, latest, status, external }) => {
      const upgrade =
        !!latest &&
        (!version || newer(latest, version)) &&
        (status === "available" || status === "failed");
      return {
        id,
        name,
        description,
        version,
        builtin: id === primarySkill && !external,
        target: upgrade ? latest : version,
      };
    });
  }

  private async bundle(id: string) {
    const bundle =
      this.options.updates.getSkill(id) ??
      (id === primarySkill ? await this.options.builtin() : undefined);
    if (bundle && bundle.frontmatter.name !== id)
      throw new Error("Mismatched skill");
    return bundle;
  }

  async list() {
    await this.options.updates.ready;
    if (this.options.stopped()) throw new Error("Stopped");
    const files = this.options.files();
    const clients = await detectedAgents(files);
    const skills = [];
    for (const entry of this.catalog()) {
      const bundle = await this.bundle(entry.id);
      const versions = bundle
        ? await this.options.updates.skillVersions(entry.id)
        : undefined;
      const agents = await Promise.all(
        clients.map(async (client) => {
          let status: SkillStatus;
          let path: string | undefined;
          let version: string | undefined;
          try {
            path = skillDirectory(files, client, entry.id);
            if (!path || !entry.target) status = "unsupported";
            else if (bundle)
              ({ status, version } = await inspectSkillState(
                files,
                client,
                bundle,
                versions,
              ));
            // Discovering a new skill must not fetch it or take over a user's
            // pre-existing folder. Its contents are checked again after download.
            else status = (await files.exists(path)) ? "modified" : "available";
          } catch {
            status = "error";
          }
          // A manual version may be newer than the active component after
          // restoring the bundled copy. Only a newer target is an upgrade.
          if (version && (status === "installed" || status === "update"))
            status = newer(entry.target, version) ? "update" : "installed";
          return { client, status, path, version };
        }),
      );
      skills.push({ ...entry, agents });
    }
    return { clients, skills };
  }

  // Called only for an explicit component update or the selected auto mode.
  // A matching manual copy is not consent to manage it.
  async synchronize(id: string, bundle: SkillBundle) {
    if (id !== bundle.frontmatter.name) return true;
    const files = this.options.files();
    if (!files.home) return false;
    const versions = await this.options.updates.skillVersions(id, true);
    let warning = false;
    for (const client of await detectedAgents(files)) {
      if (this.options.stopped()) return true;
      try {
        const status = await inspectSkill(files, client, bundle, versions);
        if (status === "update")
          await changeSkill(files, client, bundle, "update", versions);
        if (status === "modified" || status === "error") warning = true;
      } catch {
        warning = true;
      }
    }
    return warning;
  }

  private async applyToAgent(
    target: Target,
    action: Exclude<Action, "installLocal">,
    files: ConnectorFiles,
    bundle: SkillBundle,
    versions: ReadonlyMap<string, string>,
  ): Promise<Outcome> {
    const { client, installedVersion } = target;
    try {
      const { status, version } = await inspectSkillState(
        files,
        client,
        bundle,
        versions,
      );
      if (this.options.stopped()) return outcome(target, "unavailable");
      if (status === "error") return outcome(target, "io");
      if (status === "unsupported") return outcome(target, "unavailable");
      if (status === "modified") return outcome(target, "modified");
      // Re-releasing identical bytes needs no write. Otherwise require the
      // observed version to still match the preview, and never downgrade.
      if (action === "update" && status === "installed") return outcome(target);
      if (
        (installedVersion !== undefined && installedVersion !== version) ||
        (action === "update" && version && !newer(target.version, version))
      )
        return outcome(target, "changed");
      await changeSkill(files, client, bundle, action, versions, version);
      return outcome(target);
    } catch (error) {
      return outcome(target, error instanceof SkillConflict ? "changed" : "io");
    }
  }

  async apply(action: Action, targets: Target[]): Promise<Outcome[]> {
    if (
      this.busy ||
      this.options.stopped() ||
      !["install", "installLocal", "update", "adopt", "remove"].includes(
        action,
      ) ||
      !Array.isArray(targets) ||
      !targets.length ||
      targets.length > (maxSkills + 1) * MCP_CLIENTS.filter(isMcpAgent).length
    )
      throw new Error("Invalid or busy skill operation");
    this.busy = true;
    try {
      const groups = new Map<string, Target[]>();
      for (const { id, client, version, installedVersion } of targets) {
        const group = groups.get(id) ?? [];
        if (
          typeof id !== "string" ||
          !isMcpAgent(client) ||
          typeof version !== "string" ||
          !version ||
          (installedVersion !== undefined &&
            typeof installedVersion !== "string") ||
          group.some(
            (item) => item.client === client || item.version !== version,
          )
        )
          throw new Error("Invalid skill target");
        group.push({ id, client, version, installedVersion });
        groups.set(id, group);
      }
      await this.options.updates.ready;
      const files = this.options.files();
      const available = new Set(await detectedAgents(files));
      const results: Outcome[] = [];
      const { updates, stopped } = this.options;
      for (const [id, group] of groups) {
        const entry = this.catalog().find((row) => row.id === id);
        const version = group[0].version;
        const local =
          action === "installLocal" ||
          action === "remove" ||
          action === "adopt";
        const fail = (reason: Reason) => {
          for (const target of group)
            results.push(
              outcome(
                target,
                available.has(target.client) ? reason : "missing",
              ),
            );
        };
        if (
          !entry ||
          !group.some((item) => available.has(item.client)) ||
          version !== (local ? entry.version : entry.target)
        ) {
          fail("changed");
          continue;
        }
        if (stopped() || updates.synchronizing) {
          fail(stopped() ? "unavailable" : "busy");
          continue;
        }
        if (!local && version !== entry.version) {
          // Fetch once per skill. A failure never silently substitutes an old
          // version. Only installLocal may explicitly request the local copy.
          try {
            const failure = await updates.install(
              id === primarySkill ? "skill" : id,
              {
                syncClients: false,
              },
            );
            if (failure) {
              fail(failure);
              continue;
            }
          } catch {
            fail(stopped() ? "unavailable" : "busy");
            continue;
          }
        }
        if (stopped() || updates.synchronizing) {
          fail(stopped() ? "unavailable" : "busy");
          continue;
        }
        if (this.catalog().find((row) => row.id === id)?.version !== version) {
          fail("changed");
          continue;
        }
        // Keep one stable release snapshot across all destinations, including
        // the final detection pass after any slow network operation.
        this.writing = true;
        try {
          const bundle = await this.bundle(id);
          if (!bundle) {
            fail("unavailable");
            continue;
          }
          const detected = await detectedAgents(files);
          const versions = await updates.skillVersions(id, action !== "remove");
          const operation = action === "installLocal" ? "install" : action;
          for (const target of group) {
            if (
              !available.has(target.client) ||
              !detected.includes(target.client)
            ) {
              results.push(outcome(target, "missing"));
              continue;
            }
            results.push(
              await this.applyToAgent(
                target,
                operation,
                files,
                bundle,
                versions,
              ),
            );
          }
        } catch {
          fail("io");
        } finally {
          this.writing = false;
        }
      }
      return results;
    } finally {
      this.busy = false;
    }
  }
}
