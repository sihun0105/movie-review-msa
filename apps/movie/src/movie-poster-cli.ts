import { MySQLPrismaService } from '@app/prisma';
import { ConsoleLogger, Logger, LogLevel } from '@nestjs/common';
import { MovieMetadataResolverService } from './movie-metadata-resolver.service';
import { MoviePosterMaintenanceService } from './movie-poster-maintenance.service';
import { MoviePosterStorageService } from './movie-poster-storage.service';

const usage =
  'posters audit [--repair] [beforeMovieCd] | posters retry <movieCd>';

class PosterCliLogger extends ConsoleLogger {
  protected printMessages(
    messages: unknown[],
    context?: string,
    severity?: LogLevel,
  ) {
    super.printMessages(messages, context, severity, 'stderr');
  }
}

function parseMovieCd(value: string | undefined): number {
  if (!value || !/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647) {
    throw new Error('movieCd must be a positive 32-bit integer');
  }
  return Number(value);
}

export async function runMoviePosterCli(args: string[]) {
  Logger.overrideLogger(new PosterCliLogger());
  if (args.length === 0 || (args.length === 1 && args[0] === '--help')) {
    console.log(usage);
    return;
  }
  const [command, ...options] = args;
  const repair = command === 'audit' && options[0] === '--repair';
  if (repair) options.shift();
  if (options.length > 1 || (command !== 'audit' && command !== 'retry')) {
    throw new Error(usage);
  }
  const movieCd =
    command === 'retry' || options.length
      ? parseMovieCd(options[0])
      : undefined;

  const prisma = new MySQLPrismaService();
  const storage = new MoviePosterStorageService();
  try {
    const maintenance = new MoviePosterMaintenanceService(
      prisma,
      new MovieMetadataResolverService(),
      storage,
    );
    const result =
      command === 'retry'
        ? await maintenance.retry(movieCd!)
        : await maintenance.audit(movieCd, repair);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    storage.onModuleDestroy();
    await prisma.$disconnect();
  }
}
