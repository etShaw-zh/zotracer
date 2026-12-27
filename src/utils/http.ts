/**
 * Utility functions for making HTTP requests
 */

import { getPref } from "./prefs";

export class HttpClient {
  private static getFlomoWebhookUrl(): string {
    const webhookUrl = String(getPref("flomo.webhook.url") || "").trim();
    if (!webhookUrl) {
      throw new Error(
        "Set the Flomo webhook URL in the dashboard under Settings → Data.",
      );
    }
    return webhookUrl;
  }

  /**
   * Send a POST request to Flomo with the given content
   * @param content The content to send to Flomo
   * @returns The response from Flomo
   */
  public static async sendToFlomo(content: string): Promise<Response> {
    try {
      const response = await fetch(this.getFlomoWebhookUrl(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          content,
        }),
      });

      const data = (await response.json()) as { code?: number };
      if (data.code === -1) {
        throw new Error("This feature requires Flomo PRO membership");
      }

      if (!response.ok) {
        throw new Error(`Failed to send to Flomo: ${response.statusText}`);
      }

      return response;
    } catch (error) {
      // Network errors can contain the complete, private webhook URL.
      ztoolkit.log("[ZoTracer] Error sending to Flomo");
      throw error;
    }
  }
}
