const DEFAULT_ALLOWED_ORIGINS = [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:4173',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:4173',
    'https://www.tastifyy.in',
    'https://tastifyy.in',
    'https://tastifyy.pranavshende.online',
];
const REQUIRED_PRODUCTION_ORIGINS = ['https://www.tastifyy.in', 'https://tastifyy.in'];
/**
 * Resolves the explicit CORS allowlist shared by Express and Socket.IO
 * without falling back to wildcard origins.
 */
export function getAllowedOrigins() {
    const configured = process.env.CORS_ORIGIN
        ? process.env.CORS_ORIGIN.split(',')
            .map((origin) => origin.trim())
            .filter((origin) => origin.length > 0 && origin !== '*')
        : [...DEFAULT_ALLOWED_ORIGINS];
    const origins = configured.length > 0 ? [...configured] : [...DEFAULT_ALLOWED_ORIGINS];
    for (const domain of REQUIRED_PRODUCTION_ORIGINS) {
        if (!origins.includes(domain)) {
            origins.push(domain);
        }
    }
    return origins;
}
//# sourceMappingURL=cors.js.map