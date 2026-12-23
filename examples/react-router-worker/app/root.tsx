import { Links, Outlet, Scripts, ScrollRestoration } from "react-router";
import "./style.css";

export default function Root() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Palette contrast report</title>
        <Links />
      </head>
      <body>
        <main><Outlet /></main>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}
