"use client";

import dynamic from "next/dynamic";
import "swagger-ui-react/swagger-ui.css";

const SwaggerUI = dynamic(() => import("swagger-ui-react"), {
  ssr: false,
  loading: () => <p style={{ padding: "1.5rem", color: "#526071" }}>Loading API explorer…</p>,
});

export default function SwaggerExplorer() {
  return (
    <div className="swagger-shell">
      <SwaggerUI
        url="/api/openapi.json"
        docExpansion="list"
        defaultModelsExpandDepth={-1}
        filter
        deepLinking
        persistAuthorization={false}
        tryItOutEnabled
        supportedSubmitMethods={["get", "post", "put", "delete"]}
        displayRequestDuration
      />
    </div>
  );
}
