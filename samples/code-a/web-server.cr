require "http/server"
require "json"

# Serves a random proverb.
struct Proverb
  include JSON::Serializable
  getter text : String, language : String

  def initialize(@text, @language)
  end
end

PROVERBS = [
  Proverb.new("Still waters run deep", "English"),
  Proverb.new("Quien no arriesga no gana", "Spanish"),
  Proverb.new("Gutta cavat lapidem", "Latin"),
]

server = HTTP::Server.new([HTTP::LogHandler.new]) do |context|
  case context.request.path
  when "/"
    context.response.content_type = "application/json"
    PROVERBS.sample.to_json(context.response)
  else
    context.response.respond_with_status(:not_found)
  end
end

address = server.bind_tcp(ENV.fetch("PORT", "8080").to_i)
puts "Listening on http://#{address}"
spawn { sleep 1.hour; puts "#{PROVERBS.size} proverbs, still here" }
server.listen
