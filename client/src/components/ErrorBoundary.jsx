import { Component, useEffect, useRef } from "react";

const FALLBACK = {
  map: {
    title: "The map stopped working",
    text: "Your settings are saved. Reload the page to start the map again.",
  },
  mapDownload: {
    title: "The map couldn't load",
    text: "Search still works. Reload the page to try the map again.",
  },
  noWebGL: {
    title: "This browser can't draw the map",
    text: "Search still works. To see the map, turn on hardware acceleration in the browser's settings, or use another browser.",
    reload: false,
  },
  panel: {
    title: "The panel stopped working",
    text: "Your settings are saved. Reload the page to start again.",
  },
  app: {
    title: "Something went wrong",
    text: "Reload the page to start again.",
  },
};

// Errors with a message of their own: a map that couldn't be loaded (App.jsx,
// CityMap.jsx), and MapLibre's for a browser without WebGL 2.
const BY_ERROR = { MapDownloadError: "mapDownload", GPUInitializationError: "noWebGL" };

// Catches a crash in part of the page (card 14), so it shows a message with
// a Reload button instead of going blank. The map and the panel each have
// one, so a crash in one leaves the other working; a last one wraps the app.
export default class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error(`The ${this.props.name} crashed:`, error, info.componentStack);
    this.props.onError?.();
  }

  render() {
    if (!this.state.error) return this.props.children;
    const name = BY_ERROR[this.state.error.name] ?? this.props.name;
    return <Fallback name={name} className={this.props.className} />;
  }
}

function Fallback({ name, className = "" }) {
  const button = useRef(null);
  const { title, text, reload = true } = FALLBACK[name] ?? FALLBACK.app;

  // Move focus to the way out, so keyboard and screen reader users land on
  // it, unless they're busy elsewhere, such as typing an address.
  useEffect(() => {
    if (document.activeElement === document.body) button.current?.focus();
  }, []);

  return (
    <div className={`crash ${className}`} role="alert">
      <h2 className="crash__title">{title}</h2>
      <p>{text}</p>
      {reload && (
        <button ref={button} type="button" className="button button--primary" onClick={() => window.location.reload()}>
          Reload the page
        </button>
      )}
    </div>
  );
}
