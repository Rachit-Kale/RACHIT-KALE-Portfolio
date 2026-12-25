import { Link, useLocation } from "react-router-dom";
import { motion } from "motion/react";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { Navbar } from "../components/Navbar";

interface NotFoundProps {
  notFoundType?: "route" | "project" | "demo";
  projectName?: string;
  projectId?: string | number;
}

export function NotFound({ notFoundType = "route", projectName: propProjectName, projectId: propProjectId }: NotFoundProps) {
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  
  const isDemo = notFoundType === "demo" || searchParams.get("type") === "demo" || location.pathname.includes("demo");
  const isProject = notFoundType === "project" || searchParams.get("type") === "project";

  const queryProjectName = searchParams.get("project") || (location.state as { projectTitle?: string })?.projectTitle;
  const queryProjectId = searchParams.get("id") || (location.state as { projectId?: string | number })?.projectId;
  const currentProjectName = propProjectName || queryProjectName;
  const currentProjectId = propProjectId || queryProjectId;

  let title = "Page Not Found";
  let message = "The page you are looking for doesn't exist, has been removed, or is temporarily unavailable.";

  if (isDemo) {
    title = "Demo Not Available";
    message = currentProjectName 
      ? `The live demo for "${currentProjectName}" is currently unavailable or still in development.`
      : "The live demo for this project is currently unavailable or still in development.";
  } else if (isProject) {
    title = "Project Not Found";
    message = "The project you are looking for could not be found or has been relocated.";
  }

  return (
    <>
      <Navbar />

      <main className="bg-background text-foreground min-h-screen flex flex-col justify-center items-center px-6 md:px-12 pt-28 pb-16 relative overflow-hidden">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="max-w-4xl w-full text-center flex flex-col items-center"
        >
          {/* Massive 404 Headline with Outline 4s and Solid 0 */}
          <h1 className="text-[32vw] sm:text-[26vw] md:text-[20vw] lg:text-[17vw] font-display font-bold tracking-tighter leading-none select-none whitespace-nowrap mb-4 flex items-center justify-center">
            <span 
              className="outline-text"
              style={{ WebkitTextStroke: "clamp(2px, 0.4vw, 4.5px) var(--color-foreground)" }}
            >
              4
            </span>
            <span className="text-foreground">0</span>
            <span 
              className="outline-text"
              style={{ WebkitTextStroke: "clamp(2px, 0.4vw, 4.5px) var(--color-foreground)" }}
            >
              4
            </span>
          </h1>

          <div className="w-12 h-0.5 bg-foreground/20 mb-8" />

          {/* Error Message */}
          <h2 className="text-2xl md:text-3xl font-display font-bold uppercase tracking-tight text-foreground mb-3">
            {title}
          </h2>

          <p className="text-muted-foreground text-base md:text-lg leading-relaxed max-w-md mb-10">
            {message}
          </p>

          {/* Simple Navigation Actions */}
          <div className="flex flex-col sm:flex-row items-center gap-4 w-full sm:w-auto">
            {currentProjectId ? (
              <Link
                to={`/project/${currentProjectId}`}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-foreground text-background px-8 py-3.5 rounded-full text-sm font-bold hover:bg-foreground/90 transition-all hover:scale-105 active:scale-95 shadow-md"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Project
              </Link>
            ) : (
              <Link
                to="/#work"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-foreground text-background px-8 py-3.5 rounded-full text-sm font-bold hover:bg-foreground/90 transition-all hover:scale-105 active:scale-95 shadow-md"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Home
              </Link>
            )}

            <Link
              to="/work"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full border border-border hover:border-foreground/40 hover:bg-muted/50 transition-all text-sm font-medium"
            >
              <span>View Projects</span>
              <ArrowUpRight className="w-4 h-4" />
            </Link>
          </div>
        </motion.div>
      </main>
    </>
  );
}
