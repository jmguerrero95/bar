import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, NestFastifyApplication } from "@nestjs/platform-fastify";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { ConfigService } from "@nestjs/config";
import helmet from "@fastify/helmet";
import { AppModule } from "./app.module";
import { ZodValidationPipe } from "nestjs-zod";
import {
  getAllowedCorsOrigins,
  validateProductionBootstrap,
} from "./core/config/env-security.util";

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: 1 }),
  );

  const config = app.get(ConfigService);
  validateProductionBootstrap(config);

  await app.register(helmet, { contentSecurityPolicy: false });

  app.enableCors({
    origin: getAllowedCorsOrigins(config),
    credentials: true,
  });

  app.setGlobalPrefix("api");

  app.useGlobalPipes(new ZodValidationPipe());

  if (config.get<string>("NODE_ENV") !== "production") {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("Bar Tomadero API")
      .setDescription("API for Bar/Tomadero SaaS MVP")
      .setVersion("0.1.0")
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, document);
  }

  const port = config.get<number>("PORT") ?? 3000;
  await app.listen(port, "0.0.0.0");
}

bootstrap();