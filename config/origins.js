const DEFAULT_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'https://coooworkai.netlify.app',
];

export const allowedOrigins = [
  ...new Set([
    ...DEFAULT_ORIGINS,
    ...(process.env.CLIENT_URL || '')
      .split(',')
      .map((origin) => origin.trim().replace(/\/+$/, ''))
      .filter(Boolean),
  ]),
];

export const isOriginAllowed = (origin) => {
  // Non-browser clients (curl, server-to-server) send no Origin header.
  if (!origin) return true;
  return allowedOrigins.includes(origin.replace(/\/+$/, ''));
};
