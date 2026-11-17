import type { Element, Root } from "hast";
import { selectAll } from "hast-util-select";
import { toText } from "hast-util-to-text";

function classNameList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return value.map((item) => String(item));
	}
	if (typeof value === "string") {
		return value.split(/\s+/).filter(Boolean);
	}
	return [];
}

function isMermaidBlock(element: Element): boolean {
	if (classNameList(element.properties?.className).includes("mermaid")) {
		return true;
	}
	return element.children.some(
		(child) =>
			child.type === "element" &&
			child.tagName === "code" &&
			classNameList(child.properties?.className).includes(
				"language-mermaid",
			),
	);
}

export const rehypeMermaidSource = () => (tree: Root) => {
	let counter = 0;
	selectAll("pre", tree).forEach((node) => {
		if (!isMermaidBlock(node)) {
			return;
		}
		const source = toText(node, { whitespace: "pre" });
		const id = `pele-${counter++}`;
		node.tagName = "pele-diagram";
		node.properties = {
			"data-pele-id": id,
		};
		node.children = [
			{
				type: "text",
				value: source,
			},
		];
	});
};
