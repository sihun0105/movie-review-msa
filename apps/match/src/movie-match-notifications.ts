import { MySQLPrismaService } from '@app/prisma';

type NotificationTransaction = Pick<MySQLPrismaService, 'movie' | '$executeRaw'>;

interface NewMatch {
  id: string;
  userno: number;
  movieTitle: string;
}

export async function notifyMovieMatchSubscribers(
  transaction: NotificationTransaction,
  post: NewMatch,
  movieCd?: number,
) {
  const title = post.movieTitle.trim();
  if (!title) return;

  const movies = await transaction.movie.findMany({
    where: movieCd ? { movieCd } : { title },
    select: { movieCd: true, title: true },
    take: 2,
  });
  const movie = movies[0];
  if (movies.length !== 1 || movie.title?.trim() !== title) return;

  const body = `‘${title}’에 새 매칭이 등록됐어요.`;
  await transaction.$executeRaw`
    INSERT INTO notifications (id, userId, type, title, body, targetId)
    SELECT CONCAT('movie_match_', ${post.id}, '_', alert.userId), alert.userId,
           'movie_match_new', '새 영화 매칭', ${body}, ${post.id}
    FROM movie_match_alerts AS alert
    JOIN User AS subscriber ON subscriber.id = alert.userId
    WHERE alert.movieCd = ${movie.movieCd}
      AND alert.userId <> ${post.userno}
      AND subscriber.deletedAt IS NULL
  `;
}
