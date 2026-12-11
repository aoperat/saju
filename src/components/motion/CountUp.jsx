import { useCountUp, useInView } from "./shared.js";

// 화면에 들어오면 0에서 목표값까지 올라가는 숫자
const CountUp = ({ value, duration = 900 }) => {
  const [ref, inView] = useInView(0.4);
  const shown = useCountUp(value, inView, duration);
  return <span ref={ref}>{shown}</span>;
};

export default CountUp;
