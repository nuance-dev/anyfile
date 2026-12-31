package org.example.report

uses java.text.NumberFormat
uses java.util.Date

class PolicyReport {
  var _policies : List<Policy> as readonly Policies
  static final var LIMIT = 1000bd

  construct(policies : List<Policy>) {
    _policies = policies
  }

  property get Expensive() : List<Policy> {
    return Policies.where(\p -> p.Premium > LIMIT)
                   .orderByDescending(\p -> p.Premium)
  }

  function print(until : Date) {
    for (p in Expensive index i) {
      if (p.Expires.before(until)) {
        print("${i + 1}. ${p.Holder?.Name ?: "Unknown"} pays ${p.Premium}")
      }
    }
  }
}
