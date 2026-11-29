/** Leaves the app for another page (e.g. the API's Microsoft sign-in). Its own module so tests can stub it. */
export function navigateAway(url: string): void {
  window.location.assign(url);
}
