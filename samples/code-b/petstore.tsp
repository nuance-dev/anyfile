import "@typespec/http";
import "@typespec/openapi3";

using TypeSpec.Http;

@service(#{ title: "Pet store" })
@server("https://pets.example.org", "The shop")
namespace PetStore;

enum Kind { cat, dog, fish, bird }

model Pet {
  @key id: int32;
  @minLength(1) name: string;
  @minValue(0) @maxValue(100) age: int32;
  kind: Kind;
}

@error
model NotFound {
  @statusCode _: 404;
  message: string;
}

@route("/pets")
interface Pets {
  @get list(@query kind?: Kind, @query limit?: int32 = 20): Pet[];
  @get read(@path id: int32): Pet | NotFound;
  @post create(@body pet: Pet): { @statusCode _: 201; @body pet: Pet };
  @delete remove(@path id: int32): void | NotFound;
}
