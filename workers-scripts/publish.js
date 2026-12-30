module.exports = async function run(ctx) {
  const payload = ctx.task?.payload || {};
  ctx.log('Запускаю кампанию и публикацию...');
  ctx.progress(100);
  return { summary: `Кампания поставлена (${payload.publishAt || 'сейчас'})` };
};
