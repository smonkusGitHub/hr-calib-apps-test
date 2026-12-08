import { InlineTextField } from "@puckeditor/core";

export default function InlineHeading({ id, value }: { id: string; value: string }) {
  return <InlineTextField componentId={id} propPath="text" value={value} isReadOnly={false} opts={{ disableLineBreaks: true }} />;
}
