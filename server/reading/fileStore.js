// 받은 풀이를 이 컴퓨터의 폴더에 JSON 파일로 저장한다(READING_STORE_DIR 을 정했을 때만).
// 파일 이름은 명식 내용의 해시다. 같은 명식을 다시 요청하면 모델을 부르지 않고 이 파일을 돌려준다.
import fs from "node:fs";
import path from "node:path";

export function createFileStore(dir) {
  const root = path.resolve(dir);
  const fileOf = (key) => path.join(root, `${key}.json`);
  return {
    get(key) {
      try {
        return JSON.parse(fs.readFileSync(fileOf(key), "utf8"));
      } catch {
        return null;
      }
    },
    set(key, value) {
      fs.mkdirSync(root, { recursive: true });
      const tmp = `${fileOf(key)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(value, null, 1), "utf8");
      fs.renameSync(tmp, fileOf(key));
    },
  };
}
