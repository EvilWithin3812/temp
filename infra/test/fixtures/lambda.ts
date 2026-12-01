// Stand-in for apps/api/src/lambda.ts so tests synth without the real entry (bundling is skipped).
export const handler = async (): Promise<{ statusCode: number }> => ({ statusCode: 200 });
