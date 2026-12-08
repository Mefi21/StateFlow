// Vercel previews without an isolated database only serve the synthetic demo.
export const demoOnlyPreview =
  process.env.VERCEL_ENV === "preview" && !process.env.DATABASE_URL;
