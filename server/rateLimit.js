// 메모리에만 두는 간단한 요청 제한. 서버를 다시 켜면 초기화된다.
// - perKey: 같은 키(접속 IP)가 windowMs 동안 보낼 수 있는 횟수
// - daily:  하루(KST) 동안 전체가 쓸 수 있는 유료 호출 횟수
export function createRateLimiter({ perKey = 6, windowMs = 60 * 60 * 1000, daily = 100, now = () => Date.now() } = {}) {
  const hits = new Map(); // key -> 요청 시각 목록
  let day = "";
  let used = 0;

  const today = () => new Date(now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const roll = () => {
    const d = today();
    if (d !== day) {
      day = d;
      used = 0;
    }
  };

  return {
    /** 이 키가 지금 한 번 더 보내도 되는가. 되면 기록하고 true. */
    take(key) {
      const t = now();
      const list = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (list.length >= perKey) {
        hits.set(key, list);
        return false;
      }
      list.push(t);
      hits.set(key, list);
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((x) => t - x < windowMs)) hits.delete(k);
      return true;
    },
    /** 오늘 유료 호출 한도가 남았는가 */
    dailyLeft() {
      roll();
      return Math.max(0, daily - used);
    },
    /** 유료 호출 한 번을 썼다고 기록한다 */
    spend() {
      roll();
      used += 1;
    },
    stats() {
      roll();
      return { day, used, daily };
    },
  };
}
