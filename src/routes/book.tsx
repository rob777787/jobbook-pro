import { createFileRoute } from "@tanstack/react-router";
import { JobbookApp } from "@/components/jobbook-app";

export const Route = createFileRoute("/book")({ component: JobbookApp });
