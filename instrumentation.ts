/** Next runs this once when the server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { assertEnv } = await import("./src/config/env");
    // Stops the server at once, with a list of what is missing.
    assertEnv(process.env);
  }
}
