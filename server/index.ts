import { createGameServer } from './server';

const port = Number(process.env.PORT ?? 3000);
createGameServer('dist').listen(port, () => console.log(`Dark Era: http://localhost:${port}`));
