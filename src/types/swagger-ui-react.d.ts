declare module "swagger-ui-react" {
  import type { ComponentType } from "react";

  type SwaggerUiProps = {
    url?: string;
    docExpansion?: "list" | "full" | "none";
    defaultModelsExpandDepth?: number;
    filter?: boolean | string;
    deepLinking?: boolean;
    persistAuthorization?: boolean;
    tryItOutEnabled?: boolean;
    supportedSubmitMethods?: string[];
    displayRequestDuration?: boolean;
  };

  const SwaggerUI: ComponentType<SwaggerUiProps>;
  export default SwaggerUI;
}
