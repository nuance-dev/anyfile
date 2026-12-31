#!/usr/bin/env ruby
# frozen_string_literal: true

require "csv"

# One day of measurements
Reading = Struct.new(:date, :low, :high, :rain, keyword_init: true) do
  def range = high - low
  def wet? = rain.positive?
end

class Diary
  include Enumerable

  def initialize(path)
    @readings = CSV.foreach(path, headers: true, converters: :numeric).map do |row|
      Reading.new(**row.to_h.transform_keys(&:to_sym))
    end
  end

  def each(&) = @readings.each(&)

  def summary
    <<~TEXT
      Days:      #{count}
      Warmest:   #{max_by(&:high).then { |r| "#{r.high}° on #{r.date}" }}
      Wet days:  #{count(&:wet?)}
      Mean swing #{(sum(&:range) / count.to_f).round(1)}°
    TEXT
  end
end

puts Diary.new(ARGV.fetch(0, "weather.csv")).summary
