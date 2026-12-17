import * as stylex from "@stylexjs/stylex";
import { rehypeMathjaxStyle } from "./rehype-mathjax";

const style = stylex.create({
	math: {
		display: "inline",
		verticalAlign: "middle",
	},
});

export const mathClassName = stylex.props(style.math).className;
export const rehypeMathjaxPlus = () => rehypeMathjaxStyle({ className: mathClassName });
