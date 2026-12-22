/*
 * Starts the unmodified Stockfish build in /stockfish, which downloads its
 * engine file itself. A failed download would stay in here as an unhandled
 * rejection, and the page would wait for nothing. Thrown again, it reaches the
 * page as this worker's "error" event.
 */
self.addEventListener("unhandledrejection", (event) => {
  event.preventDefault();
  setTimeout(() => {
    throw event.reason;
  });
});

importScripts("/stockfish/stockfish-18-lite-single.js");
