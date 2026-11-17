/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  // Le SDK Concordium charge un module WASM situe a cote de son JS. Bundle par
  // webpack, ce .wasm ne suit pas dans .next/server et toute lecture de la
  // chaine echoue en ENOENT. On le laisse donc etre charge depuis node_modules.
  serverExternalPackages: ["@concordium/web-sdk"],
};
