const api = globalThis.browser ?? globalThis.chrome;

api.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== "rates") return;
  fetch("https://api.frankfurter.dev/v2/rates?base=EUR", {
    credentials: "omit",
    referrerPolicy: "no-referrer",
  })
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    })
    .then((rates) => sendResponse({ rates }))
    .catch((error) => sendResponse({ error: error.message }));
  return true;
});
