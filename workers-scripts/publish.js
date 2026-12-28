module.exports = async function run(ctx) {
  ctx.log('Запускаю кампанию и публикацию...');
  ctx.progress(100);
  return { summary: `Кампания поставлена (${ctx.task.payload.publishAt || 'сейчас'})` };
};
