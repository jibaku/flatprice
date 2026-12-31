const api = globalThis.browser ?? globalThis.chrome;

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "rates") return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  fetch("https://api.frankfurter.dev/v2/rates?base=EUR", {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: controller.signal,
  })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((rates) => sendResponse({ rates }))
    .catch((error) => sendResponse({ error: error.message }))
    .finally(() => clearTimeout(timeout));
  return true;
});
