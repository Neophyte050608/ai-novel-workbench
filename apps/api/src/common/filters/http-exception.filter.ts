import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type HttpRequest = { url: string };
type HttpResponse = { headersSent?: boolean; status: (statusCode: number) => { json: (body: unknown) => void } };
type HttpExceptionLike = {
  name?: string;
  message?: string;
  getStatus: () => number;
  getResponse: () => unknown;
};
type HttpErrorLike = {
  status?: number;
  statusCode?: number;
  name?: string;
  message?: string;
};

type ErrorBody = {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

function isHttpExceptionLike(exception: unknown): exception is HttpExceptionLike {
  return exception instanceof HttpException || (
    exception !== null
    && typeof exception === 'object'
    && typeof (exception as Record<string, unknown>).getStatus === 'function'
    && typeof (exception as Record<string, unknown>).getResponse === 'function'
  );
}

function getClientHttpError(exception: unknown): { status: number; code: string; message: string } | null {
  if (!exception || typeof exception !== 'object') return null;
  const err = exception as HttpErrorLike;
  const status = typeof err.statusCode === 'number' ? err.statusCode : typeof err.status === 'number' ? err.status : null;
  if (status === null || status < 400 || status >= 500) return null;
  return {
    status,
    code: typeof err.name === 'string' && err.name ? err.name : 'BadRequestError',
    message: typeof err.message === 'string' && err.message ? err.message : 'Request failed',
  };
}

function normalizeHttpResponse(exception: HttpExceptionLike): { code: string; message: string; details?: unknown } {
  const response = exception.getResponse();
  const exceptionName = exception.name ?? 'HttpException';
  const exceptionMessage = exception.message ?? 'Request failed';
  if (typeof response === 'string') {
    return { code: exceptionName, message: response };
  }

  if (response && typeof response === 'object') {
    const payload = response as Record<string, unknown>;
    const message = Array.isArray(payload.message) ? payload.message.join('; ') : typeof payload.message === 'string' ? payload.message : exceptionMessage;
    return {
      code: typeof payload.error === 'string' ? payload.error : exceptionName,
      message,
      details: payload.details ?? payload.message,
    };
  }

  return { code: exceptionName, message: exceptionMessage };
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<HttpResponse>();
    const request = ctx.getRequest<HttpRequest>();
    if (response.headersSent) return;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ErrorBody = {
      success: false,
      error: {
        code: 'InternalServerError',
        message: 'Internal server error',
      },
    };

    if (isHttpExceptionLike(exception)) {
      status = exception.getStatus();
      body = {
        success: false,
        error: normalizeHttpResponse(exception),
      };
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = {
          success: false,
          error: { code: 'NotFound', message: 'Resource not found' },
        };
      } else if (exception.code === 'P2002') {
        status = HttpStatus.BAD_REQUEST;
        body = {
          success: false,
          error: { code: 'UniqueConstraintViolation', message: 'A resource with the same unique field already exists' },
        };
      } else if (exception.code === 'P2003') {
        status = HttpStatus.BAD_REQUEST;
        body = {
          success: false,
          error: { code: 'InvalidRelation', message: 'Referenced resource does not exist' },
        };
      }
    } else {
      const clientError = getClientHttpError(exception);
      if (clientError) {
        status = clientError.status;
        body = {
          success: false,
          error: { code: clientError.code, message: clientError.message },
        };
      } else {
        this.logger.error(`Unhandled exception on ${request.url}`, exception instanceof Error ? exception.stack : String(exception));
      }
    }

    response.status(status).json({
      ...body,
      statusCode: status,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
