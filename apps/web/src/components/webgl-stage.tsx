import { Component, type ReactNode } from "react";

type StageState = { available: boolean | null; hasError: boolean; resetKey: string };

export default class WebGLStage extends Component<
  { children: ReactNode; fallback: ReactNode; resetKey: string },
  StageState
> {
  state: StageState = { available: null, hasError: false, resetKey: this.props.resetKey };

  componentDidMount() {
    // Defer both the WebGL probe and the renderer download until after hydration.
    this.setState({ available: canUseWebgl() });
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: { resetKey: string }, state: StageState) {
    if (props.resetKey !== state.resetKey) {
      return { hasError: false, resetKey: props.resetKey };
    }
    return null;
  }

  render() {
    if (this.state.available === null) return null;
    return !this.state.available || this.state.hasError ? this.props.fallback : this.props.children;
  }
}

function canUseWebgl() {
  if (typeof WebGL2RenderingContext === "undefined") {
    return false;
  }

  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}
