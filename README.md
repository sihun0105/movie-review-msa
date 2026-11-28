## Description

Nest를 사용한 영화평론 프로젝트입니다.

- 주간 탑10개의 영화에 대하여 사용자들의 자유로운 평론이 가능합니다.
- 영화정보는 [한국영화진흥원](https://www.kobis.or.kr/kobisopenapi/homepg/main/main.do)의 open APi 를 활용하여 "하루 1회" 데이터를 업데이트 합니다.
- [프론트엔드 레포지토리](https://github.com/sihun0105/movie-review-front/tree/develop)

<p align=center>
<img src='https://github.com/sihun0105/movie-review/assets/80196373/f9bcfc11-c038-47b6-88cc-032d96bce51e'>
</p>

## Getting Started

First, run the development server:

```bash
 pnpm  dev api-gateway
 pnpm  dev user
 pnpm  dev auth
 pnpm  dev chat
 pnpm  dev cron
 pnpm  dev movie
 pnpm  dev reply
 pnpm  dev article
 pnpm  dev match
```

### generate protobuf

```

make generate_grpc_code
```

### generate prisma

```
pnpm prisma generate --schema=prisma/mysql.schema.prisma
pnpm prisma generate --schema=prisma/postgres.schema.prisma
```

### 운영 영화 포스터 점검

영화 서비스 배포 후 백엔드 Compose 디렉터리에서 실행한다. `audit`는 한 번에 최대 40편의 상태를 출력하며, 다음 페이지는 응답의 `nextBeforeMovieCd`를 넘긴다.

```bash
docker compose exec -T movie-service node dist/apps/movie/src/main.js posters audit
docker compose exec -T movie-service node dist/apps/movie/src/main.js posters retry 20050082
docker compose exec -T movie-service node dist/apps/movie/src/main.js posters audit --repair
```

`audit`는 기본적으로 읽기 전용이다. `retry`나 `audit --repair`는 비어 있거나 깨진 것이 확인된 포스터만 복구하며, 새 JPEG·PNG가 공개 HTTPS URL에서 확인된 뒤 DB를 갱신한다. 지원하지 않는 이미지 형식·호스트와 일시적인 요청 실패는 `unverified`로 표시한다. 결과 JSON은 stdout에, 진단 메시지는 stderr에 출력한다.
