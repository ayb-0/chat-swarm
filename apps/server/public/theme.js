// Applies the saved theme, or the system one, before the page paints so there is no white flash.
// Loaded as a plain blocking script by every page; the toggle button saves the choice.
(function () {
  var theme;
  try {
    theme = localStorage.getItem("chatswarm-theme");
  } catch (error) {
    // Storage can be blocked (some OBS setups); fall back to the system setting.
  }
  if (theme !== "dark" && theme !== "light") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  document.documentElement.dataset.theme = theme;
})();
