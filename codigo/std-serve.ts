// Las funciones antiguas de Lovable importan serve() de std: se redirige a Deno.serve.
export const serve = (handler: (r: Request) => Response | Promise<Response>) => Deno.serve(handler);
