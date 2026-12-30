module.exports = async function run(ctx) {
  const payload = ctx.task?.payload || {};
  const sessionsCount = Number(payload.sessionsCount) || 0;
  const publishedCount = Number(payload.publishedCount) || 0;
  ctx.progress(100);
  return {
    summary: `Сессий: ${sessionsCount}, опубликовано: ${publishedCount}, расход API: $0.00`
  };
};
