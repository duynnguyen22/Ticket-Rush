import type {
  ApiErrorBody,
  EventSummary,
  LoginResponse,
  OrderResponse,
  PaymentResponse,
  QueueStatusResponse,
  Seat,
  TicketResponse,
} from "@/types/api";

export class ApiError extends Error {
  readonly status: number;
  readonly details?: string[];

  constructor(status: number, message: string, details?: string[]) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export function formatApiError(err: ApiError): string {
  if (err.details && err.details.length > 0) {
    return `${err.message}: ${err.details.join("; ")}`;
  }
  return err.message;
}

function getServerApiBase(): string {
  return process.env.API_URL ?? "http://localhost:3000";
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    "message" in value &&
    typeof (value as { message: unknown }).message === "string"
  );
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const data: unknown = await response.json();
    if (isApiErrorBody(data)) {
      return new ApiError(response.status, data.message, data.details);
    }
  } catch {
    // Response was not JSON; fall back to status text.
  }
  const fallback = response.statusText || `Request failed (${response.status})`;
  return new ApiError(response.status, fallback);
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: "no-store",
  });
  if (!response.ok) {
    throw await parseError(response);
  }
  return (await response.json()) as T;
}

export function getEvents(): Promise<EventSummary[]> {
  return requestJson<EventSummary[]>(`${getServerApiBase()}/events`);
}

export function getEvent(id: string): Promise<EventSummary> {
  return requestJson<EventSummary>(
    `${getServerApiBase()}/events/${encodeURIComponent(id)}`,
  );
}

export function getSeats(eventId: string): Promise<Seat[]> {
  return requestJson<Seat[]>(
    `${getServerApiBase()}/events/${encodeURIComponent(eventId)}/seats`,
  );
}

export function login(email: string, password: string): Promise<LoginResponse> {
  return requestJson<LoginResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export interface CreateOrderOptions {
  accessToken: string;
  seatIds: string[];
  idempotencyKey: string;
  admissionToken?: string | null;
}

function authHeaders(accessToken: string): Record<string, string> {
  return { Authorization: `Bearer ${accessToken}` };
}

export function createOrder({
  accessToken,
  seatIds,
  idempotencyKey,
  admissionToken,
}: CreateOrderOptions): Promise<OrderResponse> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...authHeaders(accessToken),
    "Idempotency-Key": idempotencyKey,
  };
  if (admissionToken) {
    headers["X-Admission-Token"] = admissionToken;
  }
  return requestJson<OrderResponse>("/api/orders", {
    method: "POST",
    headers,
    body: JSON.stringify({ seatIds }),
  });
}

export function getOrder(
  accessToken: string,
  orderId: string,
): Promise<OrderResponse> {
  return requestJson<OrderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}`,
    { headers: authHeaders(accessToken) },
  );
}

export function createPayment(
  accessToken: string,
  orderId: string,
): Promise<PaymentResponse> {
  return requestJson<PaymentResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/payments`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
}

export function getOrderTicket(
  accessToken: string,
  orderId: string,
): Promise<TicketResponse> {
  return requestJson<TicketResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/ticket`,
    { headers: authHeaders(accessToken) },
  );
}

export function cancelOrder(
  accessToken: string,
  orderId: string,
): Promise<OrderResponse> {
  return requestJson<OrderResponse>(
    `/api/orders/${encodeURIComponent(orderId)}/cancel`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
}

export function joinEventQueue(
  accessToken: string,
  eventId: string,
): Promise<QueueStatusResponse> {
  return requestJson<QueueStatusResponse>(
    `/api/events/${encodeURIComponent(eventId)}/queue`,
    {
      method: "POST",
      headers: authHeaders(accessToken),
    },
  );
}

export function getEventQueueStatus(
  accessToken: string,
  eventId: string,
): Promise<QueueStatusResponse> {
  return requestJson<QueueStatusResponse>(
    `/api/events/${encodeURIComponent(eventId)}/queue`,
    { headers: authHeaders(accessToken) },
  );
}
