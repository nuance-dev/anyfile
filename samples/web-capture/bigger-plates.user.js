// ==UserScript==
// @name         Bigger plates
// @namespace    https://plates.example/
// @version      1.2
// @description  Click a plate to see it as large as the window
// @match        https://plates.example/*
// @grant        none
// ==/UserScript==

(() => {
  "use strict";
  for (const img of document.querySelectorAll("figure img")) {
    img.addEventListener("click", event => {
      event.preventDefault();
      img.requestFullscreen();
    });
  }
})();
