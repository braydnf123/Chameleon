import http from "node:http";

const port = Number(process.env.PORT ?? "8080");
const web = { host: "127.0.0.1", port: Number(process.env.WEB_PORT ?? "3000") };
const api = { host: "127.0.0.1", port: Number(process.env.API_PORT ?? "4000") };

function target(url = "/") {
  const path = url.split("?")[0] ?? "/";
  if (
    path === "/health" ||
    path.startsWith("/rooms") ||
    path.startsWith("/sessions") ||
    path.startsWith("/socket.io")
  ) {
    return api;
  }
  return web;
}

function proxyRequest(req, res) {
  const dest = target(req.url);
  const upstream = http.request(
    {
      host: dest.host,
      port: dest.port,
      method: req.method,
      path: req.url,
      headers: req.headers,
    },
    (incoming) => {
      res.writeHead(incoming.statusCode ?? 502, incoming.headers);
      incoming.pipe(res);
    },
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end("Upstream unavailable.");
  });
  req.pipe(upstream);
}

const server = http.createServer(proxyRequest);

server.on("upgrade", (req, socket, head) => {
  const dest = target(req.url);
  const upstream = http.request({
    host: dest.host,
    port: dest.port,
    method: req.method,
    path: req.url,
    headers: req.headers,
  });
  upstream.on("upgrade", (incoming, upstreamSocket, upstreamHead) => {
    const headers = Object.entries(incoming.headers).flatMap(([key, value]) => {
      const list = Array.isArray(value) ? value : value == null ? [] : [value];
      return list.map((item) => `${key}: ${item}`);
    });
    socket.write(
      `HTTP/1.1 ${incoming.statusCode ?? 101} ${incoming.statusMessage ?? "Switching Protocols"}\r\n${headers.join("\r\n")}\r\n\r\n`,
    );
    if (upstreamHead.length > 0) socket.write(upstreamHead);
    if (head.length > 0) upstreamSocket.write(head);
    upstreamSocket.pipe(socket);
    socket.pipe(upstreamSocket);
  });
  upstream.on("error", () => socket.destroy());
  upstream.end();
});

server.listen(port, "0.0.0.0", () => {
  console.log(JSON.stringify({ level: "info", msg: "proxy listening", port }));
});
