import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Serves api/*.ts during `npm run dev` the way Vercel does. */
function api(): Plugin {
  return {
    name: "local-api",
    configureServer(server) {
      server.middlewares.use(async (req: any, res: any, next) => {
        const url = new URL(req.url, "http://localhost");
        const name = url.pathname.match(/^\/api\/([a-z]+)$/)?.[1];
        if (!name) return next();
        try {
          const { default: handler } = await server.ssrLoadModule(`/api/${name}.ts`);
          let raw = "";
          for await (const chunk of req) raw += chunk;
          req.body = raw ? JSON.parse(raw) : undefined;
          req.query = Object.fromEntries(url.searchParams);
          res.status = (code: number) => ((res.statusCode = code), res);
          res.json = (data: unknown) => {
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(data));
          };
          await handler(req, res);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), api()],
  worker: { format: "es" }, // the label reader runs in a module worker
  optimizeDeps: { include: ["onnxruntime-web/wasm"] },
});
