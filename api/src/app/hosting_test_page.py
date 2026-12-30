PAGE = """<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Hosting test</title>
<style>
body { font: 16px system-ui; max-width: 40rem; margin: 2rem auto; padding: 0 1rem }
button { margin: 0 .5rem .5rem 0; padding: .5rem 1rem }
img { width: 16rem; background: #fff; padding: 1rem }
pre { white-space: pre-wrap; overflow-wrap: anywhere }
</style>
<h1>Hosting test</h1>
<p><label>Test key <input id="key" type="password" autocomplete="off"></label></p>
<p>
<button data-test="d1">D1 rollback</button>
<button data-test="kv">KV image</button>
<button data-test="stripe">New PayNow QR</button>
<button data-test="status">Check payment</button>
<button data-test="cron">Check cron</button>
<button data-test="email">Send one email</button>
<button data-test="repeat">Run D1, KV and QR 5 times</button>
</p>
<p><a href="/api/hosting-test/google">Google login</a></p>
<div id="qr"></div>
<pre id="log"></pre>
<script>
const log = document.getElementById("log");
let intent = "";

function jpeg() {
  const bytes = new Uint8Array(100 * 1024);
  for (let i = 0; i < bytes.length; i += 65536) {
    crypto.getRandomValues(bytes.subarray(i, i + 65536));
  }
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes;
}

async function call(name, method, path, body) {
  const headers = { "X-Hosting-Test-Key": document.getElementById("key").value };
  const started = performance.now();
  let result;
  try {
    const response = await fetch("/api/hosting-test/" + path, { method, headers, body });
    result = await response.json();
  } catch (error) {
    result = { error: String(error) };
  }
  const time = Math.round(performance.now() - started) + " ms";
  log.prepend(name + " " + time + " " + JSON.stringify(result, null, 2) + "\\n\\n");
  return result;
}

const tests = {
  d1: () => call("D1", "POST", "d1"),
  kv: () => call("KV", "POST", "kv", jpeg()),
  email: () => call("Email", "POST", "email"),
  cron: () => call("Cron", "GET", "cron"),
  status: () => intent
    ? call("Payment", "GET", "stripe/" + intent)
    : log.prepend("Make a PayNow QR first\\n\\n"),
  async stripe() {
    const result = await call("Stripe", "POST", "stripe");
    if (!result.qr_image) return;
    intent = result.id;
    const image = new Image();
    image.src = result.qr_image;
    image.alt = "Test PayNow QR";
    document.getElementById("qr").replaceChildren(image);
  },
  async repeat() {
    for (let i = 0; i < 5; i++) {
      await tests.d1();
      await tests.kv();
      await tests.stripe();
    }
  },
};

for (const button of document.querySelectorAll("button")) {
  button.onclick = async () => {
    button.disabled = true;
    await tests[button.dataset.test]();
    button.disabled = false;
  };
}
</script>
</html>
"""
