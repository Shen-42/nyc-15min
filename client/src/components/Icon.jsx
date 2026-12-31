// The few symbols the controls use, drawn as 1.75 px lines in the text's color.
// Decorative: the button or row around one has the words.
const PATHS = {
  chevron: "M4 6.5l4 4 4-4",
  close: "M3.5 3.5l9 9M12.5 3.5l-9 9",
  pin: "M8 14.5S3 10 3 6.4a5 5 0 0 1 10 0C13 10 8 14.5 8 14.5ZM8 8.1a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4Z",
};

export default function Icon({ name, size = 16 }) {
  return (
    <svg className={`icon icon--${name}`} width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d={PATHS[name]}
        stroke="currentColor"
        strokeWidth={(1.75 * 16) / size}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
