import "react";

declare module "react" {
  // CSS variables in style={{ "--name": value }}. Only an interface can be added to.
  interface CSSProperties {
    // eslint-disable-next-line typescript/consistent-indexed-object-style
    [name: `--${string}`]: string | number;
  }
}
