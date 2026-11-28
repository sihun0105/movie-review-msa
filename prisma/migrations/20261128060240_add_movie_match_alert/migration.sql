-- CreateTable
CREATE TABLE `movie_match_alerts` (
    `userId` INTEGER NOT NULL,
    `movieCd` INTEGER NOT NULL,

    INDEX `movie_match_alerts_movieCd_userId_idx`(`movieCd`, `userId`),
    PRIMARY KEY (`userId`, `movieCd`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `movie_match_alerts` ADD CONSTRAINT `movie_match_alerts_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `User`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `movie_match_alerts` ADD CONSTRAINT `movie_match_alerts_movieCd_fkey` FOREIGN KEY (`movieCd`) REFERENCES `Movie`(`movieCd`) ON DELETE CASCADE ON UPDATE CASCADE;
