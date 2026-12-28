module.exports = async function run(ctx) {
  const { scopeDepartmentId, posts = [] } = ctx.task.payload;
  const views = posts.reduce((acc, p) => acc + (Number(p.views) || 0), 0);
  const likes = posts.reduce((acc, p) => acc + (Number(p.likes) || 0), 0);
  ctx.progress(100);
  return {
    summary: `Постов: ${posts.length} • Просмотры: ${views} • Лайки: ${likes}`,
    departmentId: scopeDepartmentId || 'analytics',
    views,
    likes,
    posts
  };
};
