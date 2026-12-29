import { createGameServer } from './server';

const port = Number(process.env.PORT ?? 3000);
createGameServer('dist')
  .on('error', (error) => { throw error; })
  .listen(port, () => console.log(`Dark Era: http://localhost:${port}`));
