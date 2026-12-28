module.exports = async function run(ctx) {
  ctx.log('Выполняю произвольную задачу...');
  ctx.progress(100);
  return {
    summary: `Задача «${ctx.task.title}» выполнена`,
    echo: ctx.task.payload.note || ctx.task.payload
  };
};
