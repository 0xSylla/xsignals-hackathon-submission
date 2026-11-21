/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // Le SDK Concordium charge un module WASM situe a cote de son JS. Bundle par
  // webpack, ce .wasm ne suit pas dans .next/server et toute lecture de la
  // chaine echoue en ENOENT. On le laisse donc etre charge depuis node_modules.
  // Meme raison pour @x402/concordium, qui embarque ce SDK.
  serverExternalPackages: ["@concordium/web-sdk", "@x402/concordium"],
  // L'ancienne adresse de la page builder : les liens deja partages restent bons.
  async redirects() {
    return [
      { source: "/register", destination: "/build", permanent: true },
      { source: "/market", destination: "/discover", permanent: true },
    ];
  },
};
