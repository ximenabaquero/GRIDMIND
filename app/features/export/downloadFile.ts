/** How long the file's temporary URL is kept after the download starts: the browser reads
 *  it on its own time, and revoking it at once cancels the download in some of them. */
export const REVOKE_DELAY_MS = 10_000;

/** Saves `content` as a file of the user's device, as UTF-8. Browser only. */
export function downloadFile(fileName: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  // Some browsers only follow the click of a link that is in the page.
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
