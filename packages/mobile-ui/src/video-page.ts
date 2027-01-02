/** Safe inside a <script>: a name can't close the tag early. */
const js = (value: string) => JSON.stringify(value).replace(/</g, "\\u003c")

/**
 * A page that plays one private video in a WebView, because the apps have no native video player.
 * Load it with the API's address as `baseUrl`: the page then fetches the file from its own origin with
 * the person's token, which a plain <video src> can't send. It posts "failed" when it can't play it.
 */
export function videoPageHtml({ uri, token }: { uri: string; token: string }): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    html, body { margin: 0; height: 100%; background: #000; }
    video { width: 100%; height: 100%; object-fit: contain; display: none; }
    p { position: absolute; inset: 0; margin: 0; display: flex; align-items: center; justify-content: center; color: #ddd; font: 15px system-ui; }
  </style>
</head>
<body>
  <p id="wait" role="status">Loading the video…</p>
  <video id="video" controls playsinline></video>
  <script>
    (function () {
      var video = document.getElementById("video");
      function failed() { window.ReactNativeWebView.postMessage("failed"); }
      video.onerror = failed;
      video.onloadedmetadata = function () {
        document.getElementById("wait").remove();
        video.style.display = "block";
        var playing = video.play();
        if (playing) playing.catch(function () {}); // the play button is there
      };
      fetch(${js(uri)}, { headers: { Authorization: "Bearer " + ${js(token)} } })
        .then(function (res) { if (!res.ok) throw new Error(res.status); return res.blob(); })
        .then(function (blob) { video.src = URL.createObjectURL(blob); })
        .catch(failed);
    })();
  </script>
</body>
</html>`
}
