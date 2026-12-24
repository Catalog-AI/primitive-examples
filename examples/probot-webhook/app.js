import { saveReport } from './report.js';

export default (app) => {
  app.on('issues.closed', async (context) => {
    const { id, created_at, closed_at } = context.payload.issue;
    await saveReport(context.id, { id, created_at, closed_at });
  });
};
