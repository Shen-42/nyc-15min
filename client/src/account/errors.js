// Shared with the rest of the site (src/errors.js).
export { errorText } from "../errors";

// Supabase Auth's messages, in the site's words.
export function authMessage(error) {
  if (error?.name === "SignInDownloadError")
    return "Sign-in couldn't be loaded. Check your connection, then reload the page."; // supabase.js
  const text = error?.message ?? "";
  if (/invalid login credentials/i.test(text)) return "Wrong email or password.";
  if (/email not confirmed/i.test(text)) return "Confirm your email first. Check your inbox for the link.";
  if (/email rate limit|too many emails/i.test(text)) return "Too many emails sent. Try again in an hour.";
  if (/rate limit|too many/i.test(text)) return "Too many tries. Wait a few minutes, then try again.";
  if (/password should be at least/i.test(text)) return "Use at least 8 characters.";
  if (/same.*password|different from the old/i.test(text)) return "Choose a password you haven't used here before.";
  if (/timed? ?out|timeout|aborted/i.test(text))
    return "The sign-in service took too long to answer. Try again in a minute.";
  if (/network|fetch|load failed/i.test(text)) return "Can't reach the sign-in service. Check your connection.";
  // Its own trouble comes with nothing readable: "{}", or a complaint about a page that isn't JSON.
  if (error?.status >= 500 || ["AuthRetryableFetchError", "AuthUnknownError"].includes(error?.name))
    return "The sign-in service isn't working right now. Try again in a minute.";
  return text || "Something went wrong. Try again.";
}
