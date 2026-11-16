import { runMediaWorker } from '../src/lib/media-worker';
import { prisma } from '../src/lib/prisma';
const controller=new AbortController();
process.once('SIGTERM',()=>controller.abort());process.once('SIGINT',()=>controller.abort());
runMediaWorker(controller.signal).finally(()=>prisma.$disconnect()).catch(error=>{console.error('[media-worker]',error);process.exitCode=1;});
