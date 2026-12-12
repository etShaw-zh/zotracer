// The controller lives in the plugin sandbox, not the Dashboard window. Native
// AddonManager owns package verification, compatibility and the installation.
const RESTORE_PREF = "extensions.zotero.zotracer.update.restoreDashboard";
const RESTORE_TTL = 10 * 60 * 1000;

type UpdateState = {
  status:
    | "idle"
    | "checking"
    | "downloading"
    | "installing"
    | "complete"
    | "failed";
  version: string;
  percent: number | null;
  error: string;
};
type NativeInstall = {
  version: string;
  progress: number;
  maxProgress: number;
  error?: number;
  addListener(listener: InstallListener): void;
  removeListener(listener: InstallListener): void;
  install(): void | Promise<unknown>;
};
type InstallListener = {
  onDownloadProgress(install: NativeInstall): void;
  onDownloadEnded(install: NativeInstall): void;
  onInstallStarted(install: NativeInstall): boolean | void;
  onInstallEnded(install: NativeInstall): void;
  onDownloadFailed(install: NativeInstall): void;
  onInstallFailed(install: NativeInstall): void;
  onDownloadCancelled(install: NativeInstall): void;
  onInstallCancelled(install: NativeInstall): void;
};
type UpdateListener = {
  onUpdateAvailable(addon: unknown, install: NativeInstall): void;
  onUpdateFinished(addon: unknown, error?: number): void;
};
type Options = {
  manager: {
    UPDATE_WHEN_USER_REQUESTED: number;
    getAddonByID(id: string): Promise<{
      findUpdates(listener: UpdateListener, reason: number): void;
    } | null>;
  };
  addonID: string;
  getPref(key: string): unknown;
  setPref(key: string, value: string): void;
};

export class PluginUpdater {
  private state: UpdateState = {
    status: "idle",
    version: "",
    percent: null,
    error: "",
  };
  private observers = new Set<(state: UpdateState) => void>();
  private active = false;
  private nativeInstall?: NativeInstall;
  private listener?: InstallListener;

  constructor(private options: Options) {}

  getState(): UpdateState {
    return { ...this.state };
  }

  subscribe(observer: (state: UpdateState) => void): () => void {
    this.observers.add(observer);
    observer(this.getState());
    return () => {
      this.observers.delete(observer);
    };
  }

  private publish(patch: Partial<UpdateState>) {
    this.state = { ...this.state, ...patch };
    for (const observer of this.observers) {
      try {
        observer(this.getState());
      } catch {
        /* a closed window cannot stop installation */
      }
    }
  }

  private detach() {
    if (this.nativeInstall && this.listener)
      this.nativeInstall.removeListener(this.listener);
    this.listener = undefined;
    this.nativeInstall = undefined;
    this.active = false;
  }

  private fail(error: unknown) {
    try {
      this.options.setPref(RESTORE_PREF, "");
    } catch {
      /* best effort */
    }
    this.detach();
    this.publish({
      status: "failed",
      percent: null,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  async install(): Promise<void> {
    if (this.active) return;
    this.active = true;
    this.publish({ status: "checking", error: "", percent: null });
    try {
      const addon = await this.options.manager.getAddonByID(
        this.options.addonID,
      );
      if (!addon) throw new Error("Plugin unavailable");
      const install = await new Promise<NativeInstall>((resolve, reject) => {
        let available: NativeInstall | undefined;
        const timer = setTimeout(
          () => reject(new Error("Update check timed out")),
          30000,
        );
        try {
          addon.findUpdates(
            {
              onUpdateAvailable: (_addon, candidate) => {
                available = candidate;
              },
              onUpdateFinished: (_addon, error) => {
                clearTimeout(timer);
                if (error) reject(new Error(`Update check failed (${error})`));
                else if (available) resolve(available);
                else reject(new Error("No compatible update available"));
              },
            },
            this.options.manager.UPDATE_WHEN_USER_REQUESTED,
          );
        } catch (error) {
          clearTimeout(timer);
          reject(error);
        }
      });
      this.nativeInstall = install;
      const failure = (item: NativeInstall) =>
        this.fail(`Update failed (${item.error || "cancelled"})`);
      this.listener = {
        onDownloadProgress: (item) =>
          this.publish({
            status: "downloading",
            percent:
              item.maxProgress > 0
                ? Math.min(
                    100,
                    Math.max(
                      0,
                      Math.round((item.progress / item.maxProgress) * 100),
                    ),
                  )
                : null,
          }),
        onDownloadEnded: () =>
          this.publish({ status: "installing", percent: null }),
        onInstallStarted: () => {
          try {
            // A slow download must not expire the restoration request.
            this.options.setPref(
              RESTORE_PREF,
              JSON.stringify({
                version: install.version,
                at: Date.now(),
              }),
            );
            this.publish({ status: "installing", percent: null });
          } catch (error) {
            this.fail(error);
            return false; // Native AddonInstall cancels before unloading us.
          }
        },
        onInstallEnded: () => {
          // The new sandbox consumes the restore request during startup.
          this.detach();
          this.publish({ status: "complete", percent: 100 });
        },
        onDownloadFailed: failure,
        onInstallFailed: failure,
        onDownloadCancelled: failure,
        onInstallCancelled: failure,
      };
      // Persist before installation can unload this sandbox. Failure to save
      // must not leave the user with an update that cannot restore Dashboard.
      this.options.setPref(
        RESTORE_PREF,
        JSON.stringify({ version: install.version, at: Date.now() }),
      );
      install.addListener(this.listener);
      this.publish({
        status: "downloading",
        version: install.version,
        percent: null,
      });
      const attempt = this.listener;
      void Promise.resolve(install.install()).catch((error) => {
        // A failed native download may reject after its listener triggered a retry.
        if (this.listener === attempt) this.fail(error);
      });
    } catch (error) {
      this.fail(error);
    }
  }

  takeDashboardRestore(version: string): boolean {
    try {
      const raw = this.options.getPref(RESTORE_PREF);
      if (!raw) return false;
      const request = JSON.parse(String(raw));
      const age = Date.now() - request.at;
      if (!Number.isFinite(age) || age < 0 || age > RESTORE_TTL) {
        this.options.setPref(RESTORE_PREF, "");
        return false;
      }
      if (request.version !== version) return false;
      this.options.setPref(RESTORE_PREF, "");
      this.publish({ status: "complete", version, percent: 100 });
      return true;
    } catch {
      return false;
    }
  }
}
