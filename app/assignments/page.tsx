import { redirect } from "next/navigation"
export default function AssignmentsPage() {
  redirect("/?category=projects&view=expanded&filter=Experiments")
}
