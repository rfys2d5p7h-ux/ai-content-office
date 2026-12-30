module.exports = async function run(ctx) {
  const payload = ctx.task?.payload || {};
  ctx.log('Выполняю произвольную задачу...');
  ctx.progress(100);
  return {
    summary: `Задача «${ctx.task?.title || 'Zadanie'}» выполнена`,
    echo: payload.note || payload
  };
};
