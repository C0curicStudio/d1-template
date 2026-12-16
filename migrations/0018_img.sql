-- 题目配图：真实图片（照片、截图、实验图），JSON 数组，元素是 photos.key（qimg/…）。和 fig（画板描述）并存
ALTER TABLE questions ADD COLUMN img TEXT;
