import "@mantine/core/styles.css";
import "./styles.css";
import { MantineProvider, type MantineColorsTuple } from "@mantine/core";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

const mint: MantineColorsTuple = [
  "#e7fff6",
  "#c8f6e6",
  "#99ebcf",
  "#62dcb4",
  "#3dcea0",
  "#2ec495",
  "#22ad82",
  "#168f6b",
  "#0c7356",
  "#045842",
];

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing root element");
}

createRoot(root).render(
  <StrictMode>
    <MantineProvider
      defaultColorScheme="dark"
      theme={{
        primaryColor: "mint",
        colors: { mint },
        defaultRadius: "xl",
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        headings: {
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        },
      }}
    >
      <App />
    </MantineProvider>
  </StrictMode>,
);
