import "./motion.css";

/**
 * 키네틱 타이포: 글자(또는 단어)가 가림막 아래에서 하나씩 밀려 올라온다.
 * punch를 켜면 크게 나타났다가 제 크기로 줄어드는 강조 등장이 된다.
 */
const KineticText = ({
  text,
  by = "char",
  delay = 0,
  stagger = 0.06,
  punch = false,
  highlight = [],
  className = "",
  as: Tag = "span",
}) => {
  const parts = by === "word" ? text.split(" ") : [...text];
  return (
    <Tag className={`mg-kinetic ${className}`} aria-label={text}>
      {parts.map((part, i) => (
        <span
          key={i}
          className={`mg-kinetic-mask ${punch ? "is-open" : ""} ${highlight.some((h) => part.includes(h)) ? "cz-hi" : ""}`}
          aria-hidden="true"
        >
          <span
            className={`mg-kinetic-part ${punch ? "is-punch" : ""}`}
            style={{ animationDelay: `${delay + i * stagger}s` }}
          >
            {part === " " ? " " : part}
          </span>
          {by === "word" && i < parts.length - 1 ? " " : ""}
        </span>
      ))}
    </Tag>
  );
};

export default KineticText;
