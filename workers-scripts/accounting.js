module.exports = async function run(ctx) {
  const { sessionsCount = 0, publishedCount = 0 } = ctx.task.payload;
  ctx.progress(100);
  return {
    summary: `Сессий: ${sessionsCount}, опубликовано: ${publishedCount}, расход API: $0.00`
  };
};
